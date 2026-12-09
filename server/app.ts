import express from 'express';
import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { DBInstance } from './db.ts';
import { hashPassword, verifyPassword } from './db.ts';
import {
  clearSessionCookie,
  createAuthMiddleware,
  setSessionCookie,
  signSessionToken,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  AiGenerationError,
  ALLOWED_DIFFICULTIES,
  ALLOWED_EXAM_TYPES,
  checkGenerationRateLimit,
  explainMistakeWithAI,
  generateQuizQuestions,
  RateLimitError,
  regenerateSingleQuestion,
  sanitizeText,
  validateQuizInput,
  ValidationError,
  type RawModelCallFn,
} from './ai.ts';
import type {
  AnalyticsData,
  AttemptDetail,
  AttemptResultItem,
  AttemptSummary,
  BookmarkItem,
  Difficulty,
  ExamType,
  Question,
  Quiz,
  User,
  UserRole,
} from '../src/types/quiz.ts';

export interface AppOptions {
  rawModelCall?: RawModelCallFn;
  bypassRateLimit?: boolean;
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

interface QuestionInputRow {
  id?: string;
  stem: string;
  options: string[];
  correct_index: number;
  explanation: string;
}

function normalizeOptions(raw: unknown): [string, string, string, string] {
  const arr = Array.isArray(raw) ? raw.map((x) => sanitizeText(x)) : [];
  while (arr.length < 4) arr.push('');
  return [arr[0] ?? '', arr[1] ?? '', arr[2] ?? '', arr[3] ?? ''];
}

function validateQuestionsForPublish(questions: QuestionInputRow[]): string | null {
  if (!Array.isArray(questions) || questions.length === 0) {
    return 'A quiz must contain at least one question before publishing.';
  }
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const stem = sanitizeText(q?.stem);
    if (!stem) {
      return `Question ${i + 1} has an empty question stem.`;
    }
    const opts = normalizeOptions(q?.options);
    const nonEmptyCount = opts.filter((o) => o.length > 0).length;
    if (nonEmptyCount < 2) {
      return `Question ${i + 1} must have at least 2 non-empty options.`;
    }
    const ci = Number(q?.correct_index);
    if (!Number.isInteger(ci) || ci < 0 || ci > 3 || opts[ci].length === 0) {
      return `Question ${i + 1} must have a valid correct answer selected.`;
    }
  }
  return null;
}

export function createApp(db: DBInstance, options?: AppOptions): Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const { optionalAuth, requireAuth } = createAuthMiddleware(db);

  // --- Health check ---
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // --- Auth endpoints ---
  app.get('/api/auth/me', optionalAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.user ?? null });
  });

  app.post('/api/auth/register', (req: Request, res: Response) => {
    const name = sanitizeText(req.body?.name);
    const email = sanitizeText(req.body?.email).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role: UserRole = req.body?.role === 'tutor' ? 'tutor' : 'student';

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const user: User = {
      id: makeId('usr'),
      name,
      email,
      role,
      created_at: new Date().toISOString(),
    };

    db.prepare(
      'INSERT INTO users (id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(user.id, user.name, user.email, hashPassword(password), user.role, user.created_at);

    const token = signSessionToken(user.id, user.role);
    setSessionCookie(req, res, token);
    res.status(201).json({ user, token });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const email = sanitizeText(req.body?.email).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const row = db
      .prepare('SELECT id, name, email, password_hash, role, created_at FROM users WHERE email = ?')
      .get(email) as (User & { password_hash: string }) | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user: User = {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      created_at: row.created_at,
    };
    const token = signSessionToken(user.id, user.role);
    setSessionCookie(req, res, token);
    res.json({ user, token });
  });

  app.post('/api/auth/demo', (req: Request, res: Response) => {
    const requestedRole: UserRole = req.body?.role === 'tutor' ? 'tutor' : 'student';
    const demoEmail = requestedRole === 'tutor' ? 'tutor@smartquiz.edu' : 'student@smartquiz.edu';
    const row = db
      .prepare('SELECT id, name, email, role, created_at FROM users WHERE email = ?')
      .get(demoEmail) as User | undefined;

    if (!row) {
      res.status(404).json({ error: 'Demo account not found. Run seed script first.' });
      return;
    }
    const token = signSessionToken(row.id, row.role);
    setSessionCookie(req, res, token);
    res.json({ user: row, token });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // --- AI endpoints ---
  app.post('/api/generate-quiz', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const validated = validateQuizInput((req.body ?? {}) as Record<string, unknown>);
      if (!options?.bypassRateLimit) {
        checkGenerationRateLimit(req.user!.id);
      }
      const forceMock = Boolean(req.body?.force_mock);
      const result = await generateQuizQuestions(validated, {
        rawModelCall: options?.rawModelCall,
        forceMock,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof ValidationError || err instanceof RateLimitError || err instanceof AiGenerationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unexpected error while generating quiz.' });
    }
  });

  app.post('/api/regenerate-question', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const topic = sanitizeText(req.body?.topic);
      const notes = sanitizeText(req.body?.notes);
      const difficulty = (sanitizeText(req.body?.difficulty) || 'Mixed') as Difficulty;
      const exam_type = (sanitizeText(req.body?.exam_type) || 'Other') as ExamType;
      const existingStem = sanitizeText(req.body?.existingStem);

      if (!topic || notes.length < 200) {
        res.status(400).json({ error: 'Valid topic and notes (at least 200 characters) are required to regenerate a question.' });
        return;
      }
      if (!options?.bypassRateLimit) {
        checkGenerationRateLimit(req.user!.id);
      }

      const result = await regenerateSingleQuestion({
        topic,
        notes,
        difficulty: ALLOWED_DIFFICULTIES.includes(difficulty) ? difficulty : 'Mixed',
        exam_type: ALLOWED_EXAM_TYPES.includes(exam_type) ? exam_type : 'Other',
        existingStem,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof RateLimitError) {
        res.status(429).json({ error: err.message });
        return;
      }
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to regenerate question.',
      });
    }
  });

  app.post('/api/explain-mistake', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const questionId = sanitizeText(req.body?.question_id);
      let stem = sanitizeText(req.body?.question);
      let optionsList: string[] = Array.isArray(req.body?.options)
        ? req.body.options.map((o: unknown) => sanitizeText(o))
        : [];
      let correctIndex = Number(req.body?.correct_index);
      let notes = sanitizeText(req.body?.notes);
      const selectedIndexRaw = req.body?.selected_index;
      const selectedIndex =
        selectedIndexRaw === null || selectedIndexRaw === undefined ? null : Number(selectedIndexRaw);

      if (questionId) {
        const qRow = db
          .prepare(
            `SELECT q.stem, q.options_json, q.correct_index, qz.source_text, qz.owner_id, qz.status
             FROM questions q JOIN quizzes qz ON q.quiz_id = qz.id
             WHERE q.id = ?`
          )
          .get(questionId) as
          | {
              stem: string;
              options_json: string;
              correct_index: number;
              source_text: string;
              owner_id: string;
              status: string;
            }
          | undefined;

        if (!qRow) {
          res.status(404).json({ error: 'Question not found.' });
          return;
        }
        if (qRow.owner_id !== req.user!.id && qRow.status !== 'published') {
          res.status(403).json({ error: 'You do not have access to this question.' });
          return;
        }
        stem = qRow.stem;
        optionsList = JSON.parse(qRow.options_json) as string[];
        correctIndex = qRow.correct_index;
        notes = notes || qRow.source_text;
      }

      if (!stem || optionsList.length !== 4 || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
        res.status(400).json({ error: 'Valid question details are required for mistake explanation.' });
        return;
      }

      const explanation = await explainMistakeWithAI({
        stem,
        options: optionsList,
        selected_index: selectedIndex,
        correct_index: correctIndex,
        notes,
      });
      res.json(explanation);
    } catch {
      res.status(500).json({ error: 'Failed to generate mistake explanation.' });
    }
  });

  // --- Quiz CRUD & Publish ---
  app.get('/api/quizzes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const statusFilter = sanitizeText(req.query.status);
    let sql = `
      SELECT qz.*, COUNT(q.id) AS question_count
      FROM quizzes qz
      LEFT JOIN questions q ON q.quiz_id = qz.id
      WHERE qz.owner_id = ?
    `;
    const params: unknown[] = [req.user!.id];
    if (statusFilter === 'draft' || statusFilter === 'published') {
      sql += ' AND qz.status = ?';
      params.push(statusFilter);
    }
    sql += ' GROUP BY qz.id ORDER BY qz.updated_at DESC';

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    const quizzes: Quiz[] = rows.map((r) => ({
      id: String(r.id),
      owner_id: String(r.owner_id),
      topic: String(r.topic),
      exam_type: r.exam_type as ExamType,
      difficulty: r.difficulty as Difficulty,
      time_limit_minutes: r.time_limit_minutes === null ? null : Number(r.time_limit_minutes),
      negative_marking: Boolean(r.negative_marking),
      status: r.status as 'draft' | 'published',
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
      question_count: Number(r.question_count ?? 0),
    }));
    res.json({ quizzes });
  });

  app.get('/api/quizzes/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const quizRow = db
      .prepare(
        `SELECT qz.*, u.name AS owner_name
         FROM quizzes qz JOIN users u ON qz.owner_id = u.id
         WHERE qz.id = ?`
      )
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!quizRow) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }

    const isOwner = String(quizRow.owner_id) === req.user!.id;
    const isPublished = String(quizRow.status) === 'published';

    if (!isOwner && !isPublished) {
      res.status(403).json({ error: 'You do not have permission to access this private quiz.' });
      return;
    }

    const questionRows = db
      .prepare(
        `SELECT q.*, CASE WHEN b.user_id IS NOT NULL THEN 1 ELSE 0 END AS bookmarked
         FROM questions q
         LEFT JOIN bookmarks b ON b.question_id = q.id AND b.user_id = ?
         WHERE q.quiz_id = ?
         ORDER BY q.position ASC`
      )
      .all(req.user!.id, req.params.id) as Array<Record<string, unknown>>;

    const questions: Question[] = questionRows.map((qr) => ({
      id: String(qr.id),
      quiz_id: String(qr.quiz_id),
      position: Number(qr.position),
      stem: String(qr.stem),
      options: JSON.parse(String(qr.options_json)) as [string, string, string, string],
      correct_index: isOwner ? Number(qr.correct_index) : -1,
      explanation: isOwner ? String(qr.explanation) : '',
      bookmarked: Boolean(qr.bookmarked),
    }));

    const quiz: Quiz = {
      id: String(quizRow.id),
      owner_id: String(quizRow.owner_id),
      owner_name: String(quizRow.owner_name),
      topic: String(quizRow.topic),
      exam_type: quizRow.exam_type as ExamType,
      source_text: isOwner ? String(quizRow.source_text) : undefined,
      difficulty: quizRow.difficulty as Difficulty,
      time_limit_minutes: quizRow.time_limit_minutes === null ? null : Number(quizRow.time_limit_minutes),
      negative_marking: Boolean(quizRow.negative_marking),
      status: quizRow.status as 'draft' | 'published',
      created_at: String(quizRow.created_at),
      updated_at: String(quizRow.updated_at),
      question_count: questions.length,
      questions,
    };

    res.json({ quiz });
  });

  app.post('/api/quizzes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const topic = sanitizeText(req.body?.topic);
    const exam_type = (sanitizeText(req.body?.exam_type) || 'Other') as ExamType;
    const source_text = sanitizeText(req.body?.source_text);
    const difficulty = (sanitizeText(req.body?.difficulty) || 'Mixed') as Difficulty;
    const timeLimitRaw = req.body?.time_limit_minutes;
    const time_limit_minutes =
      timeLimitRaw === null || timeLimitRaw === undefined || timeLimitRaw === ''
        ? null
        : Math.max(1, Math.min(180, Math.round(Number(timeLimitRaw))));
    const negative_marking = Boolean(req.body?.negative_marking) ? 1 : 0;
    const rawQuestions = Array.isArray(req.body?.questions) ? (req.body.questions as QuestionInputRow[]) : [];

    if (!topic) {
      res.status(400).json({ error: 'Quiz topic is required.' });
      return;
    }
    if (!ALLOWED_EXAM_TYPES.includes(exam_type)) {
      res.status(400).json({ error: 'Invalid exam type.' });
      return;
    }
    if (!ALLOWED_DIFFICULTIES.includes(difficulty)) {
      res.status(400).json({ error: 'Invalid difficulty level.' });
      return;
    }
    if (!source_text || source_text.length < 200 || source_text.length > 15000) {
      res.status(400).json({ error: 'Source notes must be between 200 and 15,000 characters.' });
      return;
    }

    const now = new Date().toISOString();
    const quizId = makeId('quiz');

    const insertTx = db.transaction(() => {
      db.prepare(
        `INSERT INTO quizzes (id, owner_id, topic, exam_type, source_text, difficulty, time_limit_minutes, negative_marking, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`
      ).run(
        quizId,
        req.user!.id,
        topic,
        exam_type,
        source_text,
        difficulty,
        time_limit_minutes,
        negative_marking,
        now,
        now
      );

      const insertQ = db.prepare(
        `INSERT INTO questions (id, quiz_id, position, stem, options_json, correct_index, explanation)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );

      rawQuestions.forEach((q, idx) => {
        const qId = makeId('q');
        const opts = normalizeOptions(q.options);
        const ci = Number.isInteger(Number(q.correct_index)) ? Math.max(0, Math.min(3, Number(q.correct_index))) : 0;
        insertQ.run(
          qId,
          quizId,
          idx,
          sanitizeText(q.stem),
          JSON.stringify(opts),
          ci,
          sanitizeText(q.explanation)
        );
      });
    });

    insertTx();

    const createdQuestions = db
      .prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC')
      .all(quizId) as Array<Record<string, unknown>>;

    const quiz: Quiz = {
      id: quizId,
      owner_id: req.user!.id,
      topic,
      exam_type,
      source_text,
      difficulty,
      time_limit_minutes,
      negative_marking: Boolean(negative_marking),
      status: 'draft',
      created_at: now,
      updated_at: now,
      question_count: createdQuestions.length,
      questions: createdQuestions.map((qr) => ({
        id: String(qr.id),
        quiz_id: quizId,
        position: Number(qr.position),
        stem: String(qr.stem),
        options: JSON.parse(String(qr.options_json)) as [string, string, string, string],
        correct_index: Number(qr.correct_index),
        explanation: String(qr.explanation),
      })),
    };

    res.status(201).json({ quiz });
  });

  app.put('/api/quizzes/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const existing = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    if (String(existing.owner_id) !== req.user!.id) {
      res.status(403).json({ error: 'Only the quiz owner can edit this quiz.' });
      return;
    }

    const topic = req.body?.topic !== undefined ? sanitizeText(req.body.topic) : String(existing.topic);
    const exam_type = (
      req.body?.exam_type !== undefined ? sanitizeText(req.body.exam_type) : String(existing.exam_type)
    ) as ExamType;
    const difficulty = (
      req.body?.difficulty !== undefined ? sanitizeText(req.body.difficulty) : String(existing.difficulty)
    ) as Difficulty;
    const timeLimitRaw = req.body?.time_limit_minutes;
    const time_limit_minutes =
      timeLimitRaw === undefined
        ? (existing.time_limit_minutes === null ? null : Number(existing.time_limit_minutes))
        : timeLimitRaw === null || timeLimitRaw === ''
        ? null
        : Math.max(1, Math.min(180, Math.round(Number(timeLimitRaw))));
    const negative_marking =
      req.body?.negative_marking !== undefined
        ? Boolean(req.body.negative_marking)
          ? 1
          : 0
        : Number(existing.negative_marking);

    if (!topic) {
      res.status(400).json({ error: 'Quiz topic cannot be empty.' });
      return;
    }

    const rawQuestions = Array.isArray(req.body?.questions) ? (req.body.questions as QuestionInputRow[]) : null;
    if (rawQuestions && String(existing.status) === 'published') {
      const pubErr = validateQuestionsForPublish(rawQuestions);
      if (pubErr) {
        res.status(400).json({ error: pubErr });
        return;
      }
    }

    const now = new Date().toISOString();
    const updateTx = db.transaction(() => {
      db.prepare(
        `UPDATE quizzes SET topic = ?, exam_type = ?, difficulty = ?, time_limit_minutes = ?, negative_marking = ?, updated_at = ?
         WHERE id = ?`
      ).run(topic, exam_type, difficulty, time_limit_minutes, negative_marking, now, req.params.id);

      if (rawQuestions) {
        const existingQIds = new Set(
          (
            db.prepare('SELECT id FROM questions WHERE quiz_id = ?').all(req.params.id) as Array<{ id: string }>
          ).map((r) => r.id)
        );
        const keptIds = new Set<string>();

        const upsertQ = db.prepare(
          `INSERT INTO questions (id, quiz_id, position, stem, options_json, correct_index, explanation)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             position = excluded.position,
             stem = excluded.stem,
             options_json = excluded.options_json,
             correct_index = excluded.correct_index,
             explanation = excluded.explanation`
        );

        rawQuestions.forEach((q, idx) => {
          const qId = q.id && existingQIds.has(q.id) ? q.id : makeId('q');
          keptIds.add(qId);
          const opts = normalizeOptions(q.options);
          const ci = Number.isInteger(Number(q.correct_index)) ? Math.max(0, Math.min(3, Number(q.correct_index))) : 0;
          upsertQ.run(
            qId,
            req.params.id,
            idx,
            sanitizeText(q.stem),
            JSON.stringify(opts),
            ci,
            sanitizeText(q.explanation)
          );
        });

        for (const oldId of existingQIds) {
          if (!keptIds.has(oldId)) {
            db.prepare('DELETE FROM questions WHERE id = ? AND quiz_id = ?').run(oldId, req.params.id);
          }
        }
      }
    });

    updateTx();

    const updatedQs = db
      .prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC')
      .all(req.params.id) as Array<Record<string, unknown>>;

    res.json({
      quiz: {
        id: String(existing.id),
        owner_id: String(existing.owner_id),
        topic,
        exam_type,
        source_text: String(existing.source_text),
        difficulty,
        time_limit_minutes,
        negative_marking: Boolean(negative_marking),
        status: existing.status as 'draft' | 'published',
        created_at: String(existing.created_at),
        updated_at: now,
        question_count: updatedQs.length,
        questions: updatedQs.map((qr) => ({
          id: String(qr.id),
          quiz_id: String(existing.id),
          position: Number(qr.position),
          stem: String(qr.stem),
          options: JSON.parse(String(qr.options_json)) as [string, string, string, string],
          correct_index: Number(qr.correct_index),
          explanation: String(qr.explanation),
        })),
      },
    });
  });

  app.post('/api/quizzes/:id/publish', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const existing = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    if (String(existing.owner_id) !== req.user!.id) {
      res.status(403).json({ error: 'Only the quiz owner can publish this quiz.' });
      return;
    }

    const qRows = db
      .prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC')
      .all(req.params.id) as Array<Record<string, unknown>>;

    const parsedQuestions: QuestionInputRow[] = qRows.map((qr) => ({
      id: String(qr.id),
      stem: String(qr.stem),
      options: JSON.parse(String(qr.options_json)) as string[],
      correct_index: Number(qr.correct_index),
      explanation: String(qr.explanation),
    }));

    const pubErr = validateQuestionsForPublish(parsedQuestions);
    if (pubErr) {
      res.status(400).json({ error: pubErr });
      return;
    }

    const now = new Date().toISOString();
    db.prepare("UPDATE quizzes SET status = 'published', updated_at = ? WHERE id = ?").run(now, req.params.id);
    res.json({ ok: true, status: 'published', updated_at: now });
  });

  app.delete('/api/quizzes/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const existing = db.prepare('SELECT owner_id FROM quizzes WHERE id = ?').get(req.params.id) as
      | { owner_id: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    if (existing.owner_id !== req.user!.id) {
      res.status(403).json({ error: 'Only the quiz owner can delete this quiz.' });
      return;
    }

    db.prepare('DELETE FROM quizzes WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // --- Attempts & Server-Side Grading ---
  app.post('/api/attempts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const quizId = sanitizeText(req.body?.quiz_id);
    if (!quizId) {
      res.status(400).json({ error: 'quiz_id is required.' });
      return;
    }

    const quizRow = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId) as
      | Record<string, unknown>
      | undefined;

    if (!quizRow) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }

    const isOwner = String(quizRow.owner_id) === req.user!.id;
    const isPublished = String(quizRow.status) === 'published';

    if (!isOwner && !isPublished) {
      res.status(403).json({ error: 'You cannot take another user’s private draft quiz.' });
      return;
    }
    if (!isPublished) {
      res.status(400).json({ error: 'Publish this quiz before starting an attempt.' });
      return;
    }

    const allQuestions = db
      .prepare(
        `SELECT q.*, CASE WHEN b.user_id IS NOT NULL THEN 1 ELSE 0 END AS bookmarked
         FROM questions q
         LEFT JOIN bookmarks b ON b.question_id = q.id AND b.user_id = ?
         WHERE q.quiz_id = ?
         ORDER BY q.position ASC`
      )
      .all(req.user!.id, quizId) as Array<Record<string, unknown>>;

    const subsetIds = Array.isArray(req.body?.question_ids)
      ? (req.body.question_ids as unknown[]).map((id) => sanitizeText(id)).filter(Boolean)
      : null;

    const selectedQuestions =
      subsetIds && subsetIds.length > 0
        ? allQuestions.filter((q) => subsetIds.includes(String(q.id)))
        : allQuestions;

    if (selectedQuestions.length === 0) {
      res.status(400).json({ error: 'No valid questions available for this attempt.' });
      return;
    }

    const attemptId = makeId('att');
    const now = new Date().toISOString();
    const negMarking =
      req.body?.negative_marking !== undefined
        ? Boolean(req.body.negative_marking)
          ? 1
          : 0
        : Number(quizRow.negative_marking);

    const qIds = selectedQuestions.map((q) => String(q.id));

    db.prepare(
      `INSERT INTO attempts (id, quiz_id, user_id, score, max_score, correct_count, wrong_count, skipped_count, negative_marking, total, time_taken_seconds, question_ids_json, started_at, submitted_at)
       VALUES (?, ?, ?, NULL, ?, 0, 0, 0, ?, ?, 0, ?, ?, NULL)`
    ).run(
      attemptId,
      quizId,
      req.user!.id,
      selectedQuestions.length,
      negMarking,
      selectedQuestions.length,
      JSON.stringify(qIds),
      now
    );

    res.status(201).json({
      attempt: {
        id: attemptId,
        quiz_id: quizId,
        topic: String(quizRow.topic),
        exam_type: quizRow.exam_type as ExamType,
        difficulty: quizRow.difficulty as Difficulty,
        time_limit_minutes: quizRow.time_limit_minutes === null ? null : Number(quizRow.time_limit_minutes),
        negative_marking: Boolean(negMarking),
        total: selectedQuestions.length,
        started_at: now,
      },
      questions: selectedQuestions.map((qr, idx) => ({
        id: String(qr.id),
        quiz_id: quizId,
        position: idx,
        stem: String(qr.stem),
        options: JSON.parse(String(qr.options_json)) as [string, string, string, string],
        bookmarked: Boolean(qr.bookmarked),
      })),
    });
  });

  app.post('/api/attempts/:id/submit', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;

    if (!attempt) {
      res.status(404).json({ error: 'Attempt not found.' });
      return;
    }
    if (String(attempt.user_id) !== req.user!.id) {
      res.status(403).json({ error: 'You cannot submit another user’s attempt.' });
      return;
    }
    if (attempt.submitted_at) {
      res.status(400).json({ error: 'This attempt has already been submitted.' });
      return;
    }

    const qIds: string[] = attempt.question_ids_json
      ? (JSON.parse(String(attempt.question_ids_json)) as string[])
      : (
          db
            .prepare('SELECT id FROM questions WHERE quiz_id = ? ORDER BY position ASC')
            .all(String(attempt.quiz_id)) as Array<{ id: string }>
        ).map((r) => r.id);

    const questionRows = db
      .prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC')
      .all(String(attempt.quiz_id)) as Array<Record<string, unknown>>;

    const questionMap = new Map<string, Record<string, unknown>>();
    for (const qr of questionRows) {
      questionMap.set(String(qr.id), qr);
    }

    const submittedAnswers = Array.isArray(req.body?.answers)
      ? (req.body.answers as Array<{ question_id?: unknown; selected_index?: unknown }>)
      : [];

    const answerLookup = new Map<string, number | null>();
    for (const ans of submittedAnswers) {
      const qId = sanitizeText(ans?.question_id);
      if (!qId) continue;
      if (ans.selected_index === null || ans.selected_index === undefined) {
        answerLookup.set(qId, null);
      } else {
        const idx = Number(ans.selected_index);
        if (Number.isInteger(idx) && idx >= 0 && idx <= 3) {
          answerLookup.set(qId, idx);
        }
      }
    }

    const negMarking =
      req.body?.negative_marking !== undefined
        ? Boolean(req.body.negative_marking)
        : Boolean(attempt.negative_marking);

    // Server-side authoritative scoring (never trust client score)
    let correctCount = 0;
    let wrongCount = 0;
    let skippedCount = 0;

    for (const qId of qIds) {
      const qRow = questionMap.get(qId);
      if (!qRow) continue;
      const selected = answerLookup.has(qId) ? answerLookup.get(qId)! : null;
      if (selected === null) {
        skippedCount++;
      } else if (selected === Number(qRow.correct_index)) {
        correctCount++;
      } else {
        wrongCount++;
      }
    }

    const rawScore = negMarking ? correctCount - wrongCount * 0.25 : correctCount;
    const score = Math.round(rawScore * 100) / 100;
    const total = qIds.length;
    const timeTaken = Math.max(0, Math.round(Number(req.body?.time_taken_seconds ?? 0)));
    const submittedAt = new Date().toISOString();

    const submitTx = db.transaction(() => {
      db.prepare(
        `UPDATE attempts
         SET score = ?, max_score = ?, correct_count = ?, wrong_count = ?, skipped_count = ?, negative_marking = ?, total = ?, time_taken_seconds = ?, submitted_at = ?
         WHERE id = ?`
      ).run(score, total, correctCount, wrongCount, skippedCount, negMarking ? 1 : 0, total, timeTaken, submittedAt, req.params.id);

      db.prepare('DELETE FROM answers WHERE attempt_id = ?').run(req.params.id);
      const insertAns = db.prepare(
        'INSERT INTO answers (id, attempt_id, question_id, selected_index) VALUES (?, ?, ?, ?)'
      );
      for (const qId of qIds) {
        const selected = answerLookup.has(qId) ? answerLookup.get(qId)! : null;
        insertAns.run(makeId('ans'), req.params.id, qId, selected);
      }
    });

    submitTx();

    const detail = buildAttemptDetail(db, String(req.params.id), req.user!.id);
    res.json({ attempt: detail });
  });

  app.get('/api/attempts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT a.*, qz.topic AS quiz_topic, qz.exam_type, qz.difficulty
         FROM attempts a
         JOIN quizzes qz ON a.quiz_id = qz.id
         WHERE a.user_id = ? AND a.submitted_at IS NOT NULL
         ORDER BY a.submitted_at DESC`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const attempts: AttemptSummary[] = rows.map((r) => {
      const total = Number(r.total) || 1;
      const correctCount = Number(r.correct_count ?? 0);
      return {
        id: String(r.id),
        quiz_id: String(r.quiz_id),
        quiz_topic: String(r.quiz_topic),
        exam_type: r.exam_type as ExamType,
        difficulty: r.difficulty as Difficulty,
        user_id: String(r.user_id),
        score: Number(r.score ?? 0),
        max_score: Number(r.max_score ?? total),
        correct_count: correctCount,
        wrong_count: Number(r.wrong_count ?? 0),
        skipped_count: Number(r.skipped_count ?? 0),
        negative_marking: Boolean(r.negative_marking),
        total,
        percentage: Math.round((correctCount / total) * 100),
        time_taken_seconds: Number(r.time_taken_seconds ?? 0),
        started_at: String(r.started_at),
        submitted_at: String(r.submitted_at),
      };
    });

    res.json({ attempts });
  });

  app.get('/api/attempts/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const attempt = db.prepare('SELECT user_id, submitted_at FROM attempts WHERE id = ?').get(req.params.id) as
      | { user_id: string; submitted_at: string | null }
      | undefined;

    if (!attempt) {
      res.status(404).json({ error: 'Attempt not found.' });
      return;
    }
    if (attempt.user_id !== req.user!.id) {
      res.status(403).json({ error: 'You do not have permission to view this attempt.' });
      return;
    }
    if (!attempt.submitted_at) {
      res.status(400).json({ error: 'Attempt has not been submitted yet.' });
      return;
    }

    const detail = buildAttemptDetail(db, String(req.params.id), req.user!.id);
    res.json({ attempt: detail });
  });

  // --- Analytics ---
  app.get('/api/analytics', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT a.*, qz.topic AS quiz_topic, qz.exam_type
         FROM attempts a
         JOIN quizzes qz ON a.quiz_id = qz.id
         WHERE a.user_id = ? AND a.submitted_at IS NOT NULL
         ORDER BY a.submitted_at ASC`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    if (rows.length === 0) {
      const empty: AnalyticsData = {
        total_attempts: 0,
        average_accuracy: 0,
        streak_days: 0,
        best_score_pct: 0,
        trend: [],
        weak_topics: [],
      };
      res.json(empty);
      return;
    }

    let totalCorrect = 0;
    let totalQuestions = 0;
    let bestPct = 0;
    const topicMap = new Map<string, { exam_type: ExamType; attempts: number; correct: number; total: number }>();
    const daySet = new Set<string>();

    const trend = rows.map((r) => {
      const total = Number(r.total) || 1;
      const correct = Number(r.correct_count ?? 0);
      const pct = Math.round((correct / total) * 100);
      totalCorrect += correct;
      totalQuestions += total;
      if (pct > bestPct) bestPct = pct;

      const submittedDate = String(r.submitted_at).slice(0, 10);
      daySet.add(submittedDate);

      const topic = String(r.quiz_topic);
      const existing = topicMap.get(topic) ?? {
        exam_type: r.exam_type as ExamType,
        attempts: 0,
        correct: 0,
        total: 0,
      };
      existing.attempts += 1;
      existing.correct += correct;
      existing.total += total;
      topicMap.set(topic, existing);

      return {
        attempt_id: String(r.id),
        date: String(r.submitted_at),
        topic,
        percentage: pct,
      };
    });

    // Calculate consecutive day streak ending at today or latest attempt day
    const sortedDays = Array.from(daySet).sort().reverse();
    let streakDays = 0;
    if (sortedDays.length > 0) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const yesterdayStr = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      if (sortedDays[0] === todayStr || sortedDays[0] === yesterdayStr) {
        streakDays = 1;
        for (let i = 1; i < sortedDays.length; i++) {
          const prev = new Date(sortedDays[i - 1] + 'T00:00:00Z').getTime();
          const curr = new Date(sortedDays[i] + 'T00:00:00Z').getTime();
          if (Math.round((prev - curr) / 86400000) === 1) {
            streakDays++;
          } else {
            break;
          }
        }
      }
    }

    const weak_topics = Array.from(topicMap.entries())
      .map(([topic, stats]) => ({
        topic,
        exam_type: stats.exam_type,
        attempts: stats.attempts,
        average_accuracy: Math.round((stats.correct / Math.max(1, stats.total)) * 100),
      }))
      .sort((a, b) => a.average_accuracy - b.average_accuracy)
      .slice(0, 5);

    const analytics: AnalyticsData = {
      total_attempts: rows.length,
      average_accuracy: totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0,
      streak_days: streakDays,
      best_score_pct: bestPct,
      trend,
      weak_topics,
    };

    res.json(analytics);
  });

  // --- Bookmarks ---
  app.get('/api/bookmarks', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT b.created_at, q.id AS question_id, q.quiz_id, q.stem, q.options_json, q.correct_index, q.explanation,
                qz.topic AS quiz_topic, qz.exam_type
         FROM bookmarks b
         JOIN questions q ON b.question_id = q.id
         JOIN quizzes qz ON q.quiz_id = qz.id
         WHERE b.user_id = ?
         ORDER BY b.created_at DESC`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const bookmarks: BookmarkItem[] = rows.map((r) => ({
      question_id: String(r.question_id),
      quiz_id: String(r.quiz_id),
      quiz_topic: String(r.quiz_topic),
      exam_type: r.exam_type as ExamType,
      stem: String(r.stem),
      options: JSON.parse(String(r.options_json)) as [string, string, string, string],
      correct_index: Number(r.correct_index),
      explanation: String(r.explanation),
      created_at: String(r.created_at),
    }));

    res.json({ bookmarks });
  });

  app.post('/api/bookmarks', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const questionId = sanitizeText(req.body?.question_id);
    if (!questionId) {
      res.status(400).json({ error: 'question_id is required.' });
      return;
    }

    const qRow = db
      .prepare(
        `SELECT q.id, qz.owner_id, qz.status
         FROM questions q JOIN quizzes qz ON q.quiz_id = qz.id
         WHERE q.id = ?`
      )
      .get(questionId) as { id: string; owner_id: string; status: string } | undefined;

    if (!qRow) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    if (qRow.owner_id !== req.user!.id && qRow.status !== 'published') {
      res.status(403).json({ error: 'You cannot bookmark a private question.' });
      return;
    }

    db.prepare(
      'INSERT OR IGNORE INTO bookmarks (user_id, question_id, created_at) VALUES (?, ?, ?)'
    ).run(req.user!.id, questionId, new Date().toISOString());

    res.status(201).json({ ok: true, question_id: questionId });
  });

  app.delete('/api/bookmarks/:questionId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    db.prepare('DELETE FROM bookmarks WHERE user_id = ? AND question_id = ?').run(
      req.user!.id,
      req.params.questionId
    );
    res.json({ ok: true });
  });

  return app;
}

function buildAttemptDetail(db: DBInstance, attemptId: string, userId: string): AttemptDetail {
  const row = db
    .prepare(
      `SELECT a.*, qz.topic AS quiz_topic, qz.exam_type, qz.difficulty, qz.source_text, qz.owner_id
       FROM attempts a
       JOIN quizzes qz ON a.quiz_id = qz.id
       WHERE a.id = ?`
    )
    .get(attemptId) as Record<string, unknown>;

  const answerRows = db
    .prepare(
      `SELECT ans.selected_index, q.id AS question_id, q.position, q.stem, q.options_json, q.correct_index, q.explanation,
              CASE WHEN b.user_id IS NOT NULL THEN 1 ELSE 0 END AS bookmarked
       FROM answers ans
       JOIN questions q ON ans.question_id = q.id
       LEFT JOIN bookmarks b ON b.question_id = q.id AND b.user_id = ?
       WHERE ans.attempt_id = ?
       ORDER BY q.position ASC`
    )
    .all(userId, attemptId) as Array<Record<string, unknown>>;

  const items: AttemptResultItem[] = answerRows.map((ar) => {
    const selectedIndex = ar.selected_index === null ? null : Number(ar.selected_index);
    const correctIndex = Number(ar.correct_index);
    return {
      question_id: String(ar.question_id),
      position: Number(ar.position),
      stem: String(ar.stem),
      options: JSON.parse(String(ar.options_json)) as [string, string, string, string],
      selected_index: selectedIndex,
      correct_index: correctIndex,
      explanation: String(ar.explanation),
      is_correct: selectedIndex !== null && selectedIndex === correctIndex,
      is_skipped: selectedIndex === null,
      bookmarked: Boolean(ar.bookmarked),
    };
  });

  const total = Number(row.total) || 1;
  const correctCount = Number(row.correct_count ?? 0);

  return {
    id: String(row.id),
    quiz_id: String(row.quiz_id),
    quiz_topic: String(row.quiz_topic),
    exam_type: row.exam_type as ExamType,
    difficulty: row.difficulty as Difficulty,
    user_id: String(row.user_id),
    score: Number(row.score ?? 0),
    max_score: Number(row.max_score ?? total),
    correct_count: correctCount,
    wrong_count: Number(row.wrong_count ?? 0),
    skipped_count: Number(row.skipped_count ?? 0),
    negative_marking: Boolean(row.negative_marking),
    total,
    percentage: Math.round((correctCount / total) * 100),
    time_taken_seconds: Number(row.time_taken_seconds ?? 0),
    started_at: String(row.started_at),
    submitted_at: String(row.submitted_at),
    source_text: String(row.owner_id) === userId ? String(row.source_text) : undefined,
    items,
  };
}
